-- Table privileges are separate from RLS policies. These grants let an
-- authenticated user perform the scanner's ownership-checked save flow;
-- existing RLS policies continue to limit access to that user's rows.
GRANT SELECT ON TABLE public.babies TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.meals TO authenticated;
GRANT INSERT ON TABLE public.meal_items TO authenticated;
