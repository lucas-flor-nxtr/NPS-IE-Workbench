// Runtime configuration from environment variables (App Settings / Key Vault
// references in Catalyst). Only SQL_USER and SQL_PASSWORD have no default.

const env = (name: string, fallback = "") => (process.env[name] ?? "").trim() || fallback;

export const config = {
  port: Number(env("PORT", "8080")),
  staticDir: env("STATIC_DIR", "dist"),
  sql: {
    server: env("SQL_SERVER", "nxtusnc-ea-app.database.windows.net"),
    database: env("SQL_DATABASE", "nps-ie-workbench-0e4c29"),
    user: env("SQL_USER"),
    password: env("SQL_PASSWORD"),
  },
  entra: {
    // Same App Registration as the browser sign-in (public identifiers).
    clientId: env("AZURE_AD_CLIENT_ID", "ad3f3ec9-1c66-4adc-89aa-424e80d1c084"),
    tenantId: env("AZURE_AD_TENANT_ID", "21942f3d-edf7-4805-9a5b-e03d208249c5"),
  },
  // Análise de vídeo do Yamazumi (opcional). Sem endpoint e chave o recurso fica
  // desligado e o app avisa o usuário. Dois modos:
  //   - AI Gateway da empresa (formato OpenAI): VIDEO_AI_ENDPOINT = base_url do
  //     gateway (o mesmo do exemplo do SDK Python) e VIDEO_AI_MODEL = nome do modelo.
  //   - Azure OpenAI direto: VIDEO_AI_ENDPOINT = https://<recurso>.openai.azure.com
  //     e VIDEO_AI_DEPLOYMENT = nome da implantação.
  videoAi: {
    endpoint: env("VIDEO_AI_ENDPOINT").replace(/\/+$/, ""),
    key: env("VIDEO_AI_KEY"),
    model: env("VIDEO_AI_MODEL"),
    deployment: env("VIDEO_AI_DEPLOYMENT"),
    apiVersion: env("VIDEO_AI_API_VERSION", "2024-10-21"),
  },
};

export function missingConfig(): string[] {
  const missing: string[] = [];
  if (!config.sql.user) missing.push("SQL_USER");
  if (!config.sql.password) missing.push("SQL_PASSWORD");
  return missing;
}
