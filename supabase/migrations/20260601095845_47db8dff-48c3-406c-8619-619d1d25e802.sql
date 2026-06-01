
CREATE OR REPLACE FUNCTION public.match_clients_by_name(_query text, _limit int DEFAULT 3)
RETURNS TABLE (
  id uuid,
  client_code text,
  name text,
  phone text,
  mpesa_phone text,
  similarity real
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id, c.client_code, c.name, c.phone, c.mpesa_phone,
         similarity(c.name, _query) AS similarity
  FROM public.clients c
  WHERE c.name % _query
  ORDER BY similarity DESC
  LIMIT _limit;
$$;

GRANT EXECUTE ON FUNCTION public.match_clients_by_name(text, int) TO authenticated, service_role;
