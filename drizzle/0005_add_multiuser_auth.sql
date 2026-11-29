CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_user_id_idx` ON `sessions` (`user_id`);--> statement-breakpoint
INSERT INTO `users` (`id`, `username`, `password_hash`)
SELECT 1, 'admin', 'scrypt:d0263be9a20faadc332720c08c1511b4:4ba11573b14791dfbe20d61dccd60b6ab234e863412e29bcfd5d4f5b7e5026d81355bd31f937a3697d0f7750091ccab51706db6eb36c12fc31b9f944438b31a7'
WHERE EXISTS (SELECT 1 FROM `brokers`)
   OR EXISTS (SELECT 1 FROM `assets`)
   OR EXISTS (SELECT 1 FROM `projection_assumptions`)
   OR EXISTS (SELECT 1 FROM `ui_state`);--> statement-breakpoint
CREATE TABLE `__new_brokers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_brokers`("id", "user_id", "name", "notes", "created_at") SELECT "id", 1, "name", "notes", "created_at" FROM `brokers`;--> statement-breakpoint
DROP TABLE `brokers`;--> statement-breakpoint
ALTER TABLE `__new_brokers` RENAME TO `brokers`;--> statement-breakpoint
CREATE UNIQUE INDEX `brokers_user_name_uidx` ON `brokers` (`user_id`,`name`);--> statement-breakpoint
CREATE TABLE `__new_assets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`ticker` text,
	`broker_id` integer,
	`asset_class` text NOT NULL,
	`rf_type` text,
	`tax_regime` text NOT NULL,
	`issuer` text,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`broker_id`) REFERENCES `brokers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_assets`("id", "user_id", "name", "ticker", "broker_id", "asset_class", "rf_type", "tax_regime", "issuer", "notes", "created_at") SELECT "id", 1, "name", "ticker", "broker_id", "asset_class", "rf_type", "tax_regime", "issuer", "notes", "created_at" FROM `assets`;--> statement-breakpoint
DROP TABLE `assets`;--> statement-breakpoint
ALTER TABLE `__new_assets` RENAME TO `assets`;--> statement-breakpoint
CREATE INDEX `assets_user_id_idx` ON `assets` (`user_id`);--> statement-breakpoint
CREATE TABLE `__new_projection_assumptions` (
	`user_id` integer NOT NULL,
	`index_name` text NOT NULL,
	`annual_rate` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`user_id`, `index_name`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_projection_assumptions`("user_id", "index_name", "annual_rate", "updated_at") SELECT 1, "index_name", "annual_rate", "updated_at" FROM `projection_assumptions`;--> statement-breakpoint
DROP TABLE `projection_assumptions`;--> statement-breakpoint
ALTER TABLE `__new_projection_assumptions` RENAME TO `projection_assumptions`;--> statement-breakpoint
CREATE TABLE `__new_ui_state` (
	`user_id` integer NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_ui_state`("user_id", "key", "value") SELECT 1, "key", "value" FROM `ui_state`;--> statement-breakpoint
DROP TABLE `ui_state`;--> statement-breakpoint
ALTER TABLE `__new_ui_state` RENAME TO `ui_state`;
