export type Bindings = {
  HOME_REPORTER_KV: Pick<KVNamespace, "get" | "put">;
  NOW_PLAYING: DurableObjectNamespace;
  HOME_REPORTER_PUBLIC_KEY: string;
};

export type AppEnv = {
  Bindings: Bindings;
};
