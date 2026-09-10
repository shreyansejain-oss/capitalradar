import { IssueSeverity, Provenance, ScrapeStatus, type ScrapeJob } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { ValidationIssue } from "@/lib/parsers/validate";

/**
 * ScrapeJob lifecycle helper. Every acquisition run opens a job, writes errors
 * and quality issues against it, and closes it with an explicit status.
 *
 * There is deliberately no "silent success": a job that fetched nothing, parsed
 * nothing, or hit a structural surprise is closed NEEDS_REVIEW and surfaces on
 * the Data Health page as SCRAPER FAILURE — MANUAL REVIEW REQUIRED.
 */

export type JobCounters = {
  filesDiscovered: number;
  filesFetched: number;
  rowsParsed: number;
  rowsPersisted: number;
  rowsRejected: number;
};

export class JobContext {
  readonly job: ScrapeJob;
  readonly counters: JobCounters = {
    filesDiscovered: 0, filesFetched: 0, rowsParsed: 0, rowsPersisted: 0, rowsRejected: 0,
  };
  private fatal = false;
  private reviewReason: string | null = null;
  private readonly startedAt = Date.now();

  private constructor(job: ScrapeJob) {
    this.job = job;
  }

  static async open(opts: {
    sourceId: string;
    target: string;
    parserVersion: string;
    provenance?: Provenance;
    attempt?: number;
  }): Promise<JobContext> {
    const job = await prisma.scrapeJob.create({
      data: {
        sourceId: opts.sourceId,
        target: opts.target,
        parserVersion: opts.parserVersion,
        status: ScrapeStatus.RUNNING,
        attempt: opts.attempt ?? 1,
        provenance: opts.provenance ?? Provenance.LIVE,
      },
    });
    await prisma.dataSource.update({
      where: { id: opts.sourceId },
      data: { lastAttemptAt: new Date() },
    });
    return new JobContext(job);
  }

  async error(stage: string, message: string, opts: { detail?: string; url?: string; fatal?: boolean } = {}) {
    if (opts.fatal) this.fatal = true;
    await prisma.scrapeError.create({
      data: {
        jobId: this.job.id,
        stage,
        message: message.slice(0, 2000),
        detail: opts.detail?.slice(0, 8000),
        url: opts.url,
        fatal: opts.fatal ?? false,
      },
    });
  }

  async issue(issue: ValidationIssue, snapshotId?: string) {
    await prisma.dataQualityIssue.create({
      data: {
        jobId: this.job.id,
        snapshotId,
        rule: issue.rule,
        severity: issue.severity,
        message: issue.message.slice(0, 2000),
        context: (issue.context ?? {}) as object,
      },
    });
  }

  async issues(list: ValidationIssue[], snapshotId?: string) {
    for (const i of list) await this.issue(i, snapshotId);
  }

  /** Flag a structural surprise: the source changed shape and needs a human. */
  requireReview(reason: string) {
    this.reviewReason = this.reviewReason ? `${this.reviewReason}; ${reason}` : reason;
  }

  async close(summary?: string): Promise<ScrapeStatus> {
    const c = this.counters;
    let status: ScrapeStatus;

    if (this.fatal) {
      status = ScrapeStatus.FAILED;
    } else if (this.reviewReason) {
      status = ScrapeStatus.NEEDS_REVIEW;
    } else if (c.filesDiscovered === 0) {
      status = ScrapeStatus.NEEDS_REVIEW;
      this.reviewReason = "no candidate files discovered — source layout may have changed";
    } else if (c.filesFetched === 0) {
      status = ScrapeStatus.SKIPPED_UNCHANGED;
    } else if (c.rowsPersisted === 0 && c.rowsParsed === 0) {
      status = ScrapeStatus.NEEDS_REVIEW;
      this.reviewReason = "files fetched but nothing parsed — parser may be stale";
    } else if (c.rowsRejected > c.rowsPersisted * 0.2) {
      status = ScrapeStatus.PARTIAL;
    } else {
      status = ScrapeStatus.SUCCESS;
    }

    const criticalIssues = await prisma.dataQualityIssue.count({
      where: { jobId: this.job.id, severity: IssueSeverity.CRITICAL },
    });
    if (criticalIssues > 0 && status === ScrapeStatus.SUCCESS) status = ScrapeStatus.PARTIAL;

    await prisma.scrapeJob.update({
      where: { id: this.job.id },
      data: {
        status,
        finishedAt: new Date(),
        durationMs: Date.now() - this.startedAt,
        needsReview: status === ScrapeStatus.NEEDS_REVIEW,
        reviewReason: this.reviewReason,
        summary: summary?.slice(0, 2000),
        ...c,
      },
    });

    if (status === ScrapeStatus.SUCCESS || status === ScrapeStatus.PARTIAL) {
      await prisma.dataSource.update({
        where: { id: this.job.sourceId },
        data: { lastSuccessAt: new Date(), health: status === ScrapeStatus.SUCCESS ? "HEALTHY" : "DELAYED" },
      });
    } else if (status === ScrapeStatus.FAILED || status === ScrapeStatus.NEEDS_REVIEW) {
      await prisma.dataSource.update({ where: { id: this.job.sourceId }, data: { health: "FAILED" } });
    }

    return status;
  }
}
