export class AcpRpcError extends Error {
  code?: number;
  method: string;
  data?: unknown;

  constructor(method: string, message: string, code?: number, data?: unknown) {
    super(message);
    this.name = "AcpRpcError";
    this.method = method;
    this.code = code;
    this.data = data;
  }
}
