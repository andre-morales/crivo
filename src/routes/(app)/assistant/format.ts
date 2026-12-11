/**
 * Format a byte count into a compact pt-BR file size label (KB or MB).
 */
export function formatFileSize(bytes: number): string {
	if (bytes >= 1024 * 1024) {
		return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
	}
	return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
