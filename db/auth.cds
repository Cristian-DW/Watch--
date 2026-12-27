namespace watch;

using { cuid, managed } from '@sap/cds/common';

/**
 * WebUsers — Cuentas web estándar para acceso multi-nube a WATCH v2.0.
 *
 * Almacena únicamente credenciales mínimas (hash scrypt con salt aleatorio)
 * y preferencias iniciales de incorporación, sin atributos sensibles
 * (alineado con ADR-005 y la Ley Estatutaria 1581 de 2012).
 *
 * Esta entidad NO se expone en el servicio OData /api; se gestiona
 * exclusivamente mediante los endpoints /auth/*.
 */
entity WebUsers : cuid, managed {
  email               : String(255) @mandatory;
  fullName            : String(120) @mandatory;
  passwordHash        : String(255) @mandatory;
  careerStage         : String(40);
  onboardingCompleted : Boolean default false;
}
