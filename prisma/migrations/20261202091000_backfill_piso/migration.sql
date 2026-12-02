-- Separa piso y departamento de las unidades ya cargadas: hasta ahora los dos
-- datos vivian juntos dentro de "label" ("3 B", "PB Local"). Solo toca las que
-- tienen esa forma; una cochera, un lote o "Unica" quedan como estan.
UPDATE "Unit"
SET    floor  = split_part(label, ' ', 1),
       number = substr(label, position(' ' IN label) + 1)
WHERE  floor IS NULL
  AND  number IS NULL
  AND  label ~* '^(PB|SS|[0-9]{1,3}) .+$';
