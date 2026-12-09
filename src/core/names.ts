export const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const NAME_RULE = "letters, digits, '.', '_' and '-', starting with a letter or digit";

export const isValidName = (name: string): boolean => NAME_PATTERN.test(name);

export const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;
