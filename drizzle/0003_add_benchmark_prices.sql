CREATE TABLE `benchmark_prices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`benchmark_id` text NOT NULL,
	`date` text NOT NULL,
	`close_price` text NOT NULL,
	`source` text DEFAULT 'YAHOO' NOT NULL,
	`fetched_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `benchmark_prices_id_date_uidx` ON `benchmark_prices` (`benchmark_id`,`date`);