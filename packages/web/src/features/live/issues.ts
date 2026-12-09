// Título del aviso del descubrimiento. Puro, para probarlo sin React.
import { PROJECT_CONFIG_FILE, type DiscoveryIssue } from '@pulse/shared';

/**
 * Lo que no se pudo descubrir deja el grafo incompleto; un aviso de `pulse.config.json` es algo
 * del fichero que revisar (ADR 0013).
 */
export function issuesTitle(issues: readonly DiscoveryIssue[]): string {
  const services = [
    ...new Set(issues.map((i) => i.service).filter((s) => s !== PROJECT_CONFIG_FILE)),
  ];
  if (services.length > 0) {
    return `El grafo está incompleto: no se pudo descubrir ${services.join(', ')}.`;
  }
  return `Hay algo que revisar en ${PROJECT_CONFIG_FILE}.`;
}
