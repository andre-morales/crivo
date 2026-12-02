CREATE TABLE `cached_online_valuations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`symbol` text NOT NULL,
	`date` text NOT NULL,
	`close_price` text NOT NULL,
	`adj_close_price` text NOT NULL,
	`source` text DEFAULT 'YAHOO' NOT NULL,
	`fetched_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cached_online_valuations_symbol_date_uidx` ON `cached_online_valuations` (`symbol`,`date`);
--> statement-breakpoint
DROP TABLE `benchmark_prices`;
--> statement-breakpoint
DELETE FROM `market_valuations` WHERE `source` != 'MANUAL';
--> statement-breakpoint
DROP INDEX `market_valuations_yahoo_asset_date_uidx`;
--> statement-breakpoint
DROP INDEX `market_valuations_asset_date_idx`;
--> statement-breakpoint
ALTER TABLE `market_valuations` DROP COLUMN `source`;
--> statement-breakpoint
ALTER TABLE `market_valuations` RENAME TO `manual_valuations`;
--> statement-breakpoint
CREATE INDEX `manual_valuations_asset_date_idx` ON `manual_valuations` (`asset_id`,`date`);
