BEGIN;

CREATE TABLE IF NOT EXISTS public."EywaExamSession" (
    "ticketId" UUID PRIMARY KEY,
    "challenge" VARCHAR(43) NOT NULL,
    "subject" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sessionDigest" VARCHAR(43),
    "expiresAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "EywaExamSession_challenge_key"
    ON public."EywaExamSession" ("challenge");
CREATE UNIQUE INDEX IF NOT EXISTS "EywaExamSession_sessionDigest_key"
    ON public."EywaExamSession" ("sessionDigest");
CREATE INDEX IF NOT EXISTS "EywaExamSession_expiresAt_idx"
    ON public."EywaExamSession" ("expiresAt");

ALTER TABLE public."EywaExamSession" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."EywaExamSession" FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON public."EywaExamSession" FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public."EywaExamSession" FROM authenticated;
    END IF;
END $$;

COMMIT;
