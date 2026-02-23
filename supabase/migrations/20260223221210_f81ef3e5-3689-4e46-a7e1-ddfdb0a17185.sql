-- Create storage bucket for loan application documents
INSERT INTO storage.buckets (id, name, public)
VALUES ('loan-documents', 'loan-documents', false);

-- Authenticated users can upload documents
CREATE POLICY "Authenticated users can upload loan documents"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'loan-documents' AND auth.role() = 'authenticated');

-- Authenticated users can view their uploaded documents
CREATE POLICY "Authenticated users can view loan documents"
ON storage.objects FOR SELECT
USING (bucket_id = 'loan-documents' AND auth.role() = 'authenticated');