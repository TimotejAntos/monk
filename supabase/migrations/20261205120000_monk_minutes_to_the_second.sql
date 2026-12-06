-- A lock can be any length to the second (55.7 min = 55 min 42 s), so the planned length needs decimals.
alter table public.monk_locks alter column planned_min type double precision;
