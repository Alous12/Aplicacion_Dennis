import type { DocumentData } from 'firebase-admin/firestore';

/** Nombre y apellido de una persona registrada. */
export const nombrePersona = (p: DocumentData | undefined) => [p?.nombre, p?.apellido].filter(Boolean).join(' ');
