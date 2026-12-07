export default function throwing(input: { message: string }): never {
  throw new Error(input.message);
}
