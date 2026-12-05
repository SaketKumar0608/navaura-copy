-- Allow authenticated voice and health APIs to use these tables.
-- Existing row-level security policies remain responsible for restricting
-- records to the signed-in user's profile and children.
GRANT SELECT ON TABLE public.profiles, public.babies, public.meals, public.food_introductions, public.wellness_logs TO authenticated;
GRANT SELECT, INSERT ON TABLE public.feeding_logs, public.hydration_logs TO authenticated;
