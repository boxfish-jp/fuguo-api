export type Bindings = {
  HOME_REPORTER_KV: Pick<KVNamespace, "get">;
  LIVE: DurableObjectNamespace;
  LIVE_UPDATE_SECRET: string;
};

export type AppEnv = {
  Bindings: Bindings;
};
