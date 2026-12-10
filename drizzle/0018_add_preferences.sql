CREATE TABLE `preferences` (
	`user_id` integer PRIMARY KEY NOT NULL,
	`gemini_api_key` text,
	`gemini_model` text,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
