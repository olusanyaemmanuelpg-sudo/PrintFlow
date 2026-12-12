ALTER TABLE users
  ADD COLUMN matric_number varchar(12);

ALTER TABLE users
  ADD CONSTRAINT users_matric_number_format
    CHECK (
      matric_number IS NULL
      OR matric_number ~ '^[A-Z]{3}/[0-9]{4}/[0-9]{3}$'
    );

CREATE UNIQUE INDEX users_matric_number_unique
  ON users (matric_number)
  WHERE matric_number IS NOT NULL;
