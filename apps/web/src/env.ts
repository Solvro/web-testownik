import { createEnv } from "@t3-oss/env-nextjs";
import * as z from "zod";

const aiExplicitlyDisabled = ["0", "false", "no", "off", "disabled"].includes(
  process.env.NEXT_PUBLIC_AI_ENABLED?.toLowerCase() ?? "",
);

export const env = createEnv({
  server: {
    JWT_SECRET: z.string().min(1).optional(),
    JWT_COOKIE_DOMAIN: z.string().min(1).optional(),
    INTERNAL_API_KEY: aiExplicitlyDisabled
      ? z.string().min(1).optional()
      : z.string().min(1),
    OPENAI_API_KEY: z.string().min(1).optional(),
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    XAI_API_KEY: z.string().min(1).optional(),
    /** Model for the public landing-page AI demo, as `provider:model`. */
    LANDING_AI_MODEL: z
      .string()
      .regex(/^(?:openai|xai|anthropic):\S+$/)
      .default("openai:gpt-6-luna"),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    S3_URL: z.url().optional(),
    /** Opens `/showcase/feedback` in a production build, e.g. on a preview. */
    FEEDBACK_PLAYGROUND: z.stringbool().default(false),
  },
  client: {
    NEXT_PUBLIC_API_URL: z.url(),
    NEXT_PUBLIC_SITE_URL: z.url().default("https://testownik.solvro.pl"),
    NEXT_PUBLIC_TURN_USERNAME: z.string().optional(),
    NEXT_PUBLIC_TURN_CREDENTIAL: z.string().optional(),
    NEXT_PUBLIC_ALERTS_APP_CODE: z.string().min(1).default("testownik"),
    NEXT_PUBLIC_AI_ENABLED: z.stringbool().default(true),
    NEXT_PUBLIC_UMAMI_ORIGIN: z.url().default("https://analytics.solvro.pl"),
    NEXT_PUBLIC_UMAMI_WEBSITE_ID: z
      .string()
      .min(1)
      .default("fd87b2a1-12b0-4ca2-9e6f-a85f58d981cc"),
    /** Solvro Feedback stays off until both of these are set. */
    NEXT_PUBLIC_FEEDBACK_URL: z.union([z.literal(""), z.url()]).optional(),
    NEXT_PUBLIC_FEEDBACK_APP: z.string().optional(),
  },
  experimental__runtimeEnv: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_TURN_USERNAME: process.env.NEXT_PUBLIC_TURN_USERNAME,
    NEXT_PUBLIC_TURN_CREDENTIAL: process.env.NEXT_PUBLIC_TURN_CREDENTIAL,
    NEXT_PUBLIC_ALERTS_APP_CODE: process.env.NEXT_PUBLIC_ALERTS_APP_CODE,
    NEXT_PUBLIC_AI_ENABLED: process.env.NEXT_PUBLIC_AI_ENABLED,
    NEXT_PUBLIC_UMAMI_ORIGIN: process.env.NEXT_PUBLIC_UMAMI_ORIGIN,
    NEXT_PUBLIC_UMAMI_WEBSITE_ID: process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID,
    NEXT_PUBLIC_FEEDBACK_URL: process.env.NEXT_PUBLIC_FEEDBACK_URL,
    NEXT_PUBLIC_FEEDBACK_APP: process.env.NEXT_PUBLIC_FEEDBACK_APP,
  },
});
