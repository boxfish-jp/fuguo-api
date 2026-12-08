export type Bindings = {
  HOME_REPORTER_KV: Pick<KVNamespace, "get">;
};

export type AppEnv = {
  Bindings: Bindings;
};
