-- Restore the table privileges required by existing authenticated app flows.
-- These grants do not bypass RLS; existing owner-scoped policies remain active.

GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.babies TO authenticated;
GRANT SELECT ON TABLE public.meal_images TO authenticated;
GRANT SELECT, INSERT ON TABLE public.food_introductions TO authenticated;
GRANT SELECT, INSERT ON TABLE public.wellness_logs TO authenticated;
