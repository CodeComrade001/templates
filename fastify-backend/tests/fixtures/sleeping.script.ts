export default async function sleeping(input: { ms: number }): Promise<string> {
  await new Promise((r) => setTimeout(r, input.ms));
  return 'done';
}
