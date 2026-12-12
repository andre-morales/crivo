DELETE FROM `ai_messages`;
--> statement-breakpoint
DELETE FROM `ai_conversations`;
--> statement-breakpoint
ALTER TABLE `ai_conversations` ADD `provider_session_id` text;
--> statement-breakpoint
ALTER TABLE `ai_conversations` ADD `provider_session_model` text;
--> statement-breakpoint
ALTER TABLE `ai_conversations` ADD `pending_tool_calls_json` text;
