-- New profiles receive 50 credits once, on creation; existing balances are unchanged.
ALTER TABLE public.user_profiles ALTER COLUMN credits SET DEFAULT 50;
