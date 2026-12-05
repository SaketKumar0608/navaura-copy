-- Allow authenticated mothers to read their own records under the existing RLS policies.
-- These grants provide table privileges only; row access remains scoped by the policies
-- established in 001_initial_schema.sql and 003_full_health_schema.sql.
GRANT SELECT ON TABLE public.babies TO authenticated;
GRANT SELECT ON TABLE public.feeding_logs TO authenticated;
GRANT SELECT ON TABLE public.meals TO authenticated;
GRANT SELECT ON TABLE public.food_introductions TO authenticated;
