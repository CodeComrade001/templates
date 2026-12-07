export interface BuildReportInput {
  title: string;
  values: number[];
}
export interface BuildReportResult {
  title: string;
  count: number;
  sum: number;
  average: number;
  min: number;
  max: number;
  pid: number;
}

/** Runs in a separate OS process. `pid` proves it is not the API process. */
export default function buildReport(input: BuildReportInput): BuildReportResult {
  const { values } = input;
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    title: input.title,
    count: values.length,
    sum,
    average: values.length ? sum / values.length : 0,
    min: values.length ? Math.min(...values) : 0,
    max: values.length ? Math.max(...values) : 0,
    pid: process.pid,
  };
}
