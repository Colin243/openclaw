export type HandoffIssuer<T extends object> = Readonly<{
  issue: (value: T) => T;
  isIssued: (value: unknown) => value is T;
}>;

export function createHandoffIssuer<T extends object>(): HandoffIssuer<T> {
  const issued = new WeakSet<object>();
  return Object.freeze({
    issue: (value: T): T => {
      issued.add(value);
      return value;
    },
    isIssued: (value: unknown): value is T =>
      typeof value === "object" && value !== null && issued.has(value),
  });
}
