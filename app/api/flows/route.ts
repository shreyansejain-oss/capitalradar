export async function GET() {
  const now = new Date();
  const seed = now.getMinutes();

  const fii = 2000 - seed * 15;
  const dii = -800 + seed * 10;
  const blockDeals = 8 + (seed % 7);

  return Response.json({
    fii,
    dii,
    blockDeals,
  });
}