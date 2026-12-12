export const HOME_REPORTER_TIMESTAMP_HEADER = "X-Home-Timestamp";
export const HOME_REPORTER_SIGNATURE_HEADER = "X-Home-Signature";

export const formatHomeReporterSignedPayload = (
  method: string,
  path: string,
  timestamp: string,
  bodyHashHex: string,
): string => `${method}\n${path}\n${timestamp}\n${bodyHashHex}`;
