function write(level: "info" | "error", message: string, error?: unknown) {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${message}`;
  if (error === undefined) {
    console[level](line);
  } else {
    console[level](line, error);
  }
}

export const logger = {
  info: (message: string) => write("info", message),
  error: (message: string, error?: unknown) => write("error", message, error),
};
