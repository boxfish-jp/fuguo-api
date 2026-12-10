export type ClosableSocket = {
  close: (code?: number, reason?: string) => void;
};

export type SendableSocket = {
  send: (data: string) => void;
};

export const broadcastToSockets = (
  sockets: Iterable<SendableSocket>,
  data: string,
): void => {
  for (const socket of sockets) {
    try {
      socket.send(data);
    } catch (error) {
      console.error(error);
    }
  }
};

export type AutoResponseContext = {
  setWebSocketAutoResponse: (request: string, response: string) => void;
};

export const AUTO_RESPONSE_REQUEST = "ping";
export const AUTO_RESPONSE_RESPONSE = "pong";

const SENDABLE_CLOSE_CODES: ReadonlySet<number> = new Set([
  1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011,
]);

export const isSendableCloseCode = (code: number): boolean =>
  SENDABLE_CLOSE_CODES.has(code) || (code >= 3000 && code <= 4999);

export const configureAutoResponse = (ctx: AutoResponseContext): void => {
  ctx.setWebSocketAutoResponse(AUTO_RESPONSE_REQUEST, AUTO_RESPONSE_RESPONSE);
};

export const closeSocket = (
  ws: ClosableSocket,
  code: number,
  reason: string,
): void => {
  if (isSendableCloseCode(code)) {
    ws.close(code, reason);
    return;
  }
  ws.close();
};
