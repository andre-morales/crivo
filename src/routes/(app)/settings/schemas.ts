import { z } from 'zod';

export const geminiSettingsFormSchema = z.object({
	geminiApiKey: z.string().trim().max(512, 'Chave de API muito longa.'),
	geminiModel: z.string().trim().max(128, 'Identificador de modelo muito longo.')
});
