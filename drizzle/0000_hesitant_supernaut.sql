CREATE TABLE `assets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`ticker` text,
	`asset_class` text NOT NULL,
	`rf_type` text,
	`tax_regime` text NOT NULL,
	`issuer` text,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `brokers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `brokers_name_unique` ON `brokers` (`name`);--> statement-breakpoint
CREATE TABLE `fixed_income_terms` (
	`asset_id` integer PRIMARY KEY NOT NULL,
	`indexer` text NOT NULL,
	`rate` text NOT NULL,
	`index_lag_months` integer DEFAULT 0 NOT NULL,
	`anniversary_day` integer,
	`issue_date` text,
	`maturity_date` text,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `index_rates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`index_name` text NOT NULL,
	`date` text NOT NULL,
	`value` text NOT NULL,
	`period_type` text NOT NULL,
	`source` text DEFAULT 'BCB_SGS' NOT NULL,
	`fetched_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_rates_name_date_uidx` ON `index_rates` (`index_name`,`date`);--> statement-breakpoint
CREATE TABLE `market_valuations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`asset_id` integer NOT NULL,
	`date` text NOT NULL,
	`unit_price` text NOT NULL,
	`source` text DEFAULT 'MANUAL' NOT NULL,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `market_valuations_asset_date_idx` ON `market_valuations` (`asset_id`,`date`);--> statement-breakpoint
CREATE TABLE `projection_assumptions` (
	`index_name` text PRIMARY KEY NOT NULL,
	`annual_rate` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`asset_id` integer NOT NULL,
	`broker_id` integer,
	`type` text NOT NULL,
	`date` text NOT NULL,
	`quantity` text,
	`unit_price` text,
	`gross_amount` text NOT NULL,
	`tax_amount` text DEFAULT '0' NOT NULL,
	`fee_amount` text DEFAULT '0' NOT NULL,
	`contracted_rate` text,
	`split_ratio` text,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`broker_id`) REFERENCES `brokers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `transactions_asset_date_idx` ON `transactions` (`asset_id`,`date`);