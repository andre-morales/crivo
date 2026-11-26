PRAGMA foreign_keys=OFF;--> statement-breakpoint
ALTER TABLE `assets` ADD `broker_id` integer REFERENCES `brokers`(`id`) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
UPDATE `assets` SET `broker_id` = (
	SELECT `t`.`broker_id`
	FROM `transactions` AS `t`
	WHERE `t`.`asset_id` = `assets`.`id` AND `t`.`broker_id` IS NOT NULL
	ORDER BY `t`.`date` DESC, `t`.`id` DESC
	LIMIT 1
);--> statement-breakpoint
CREATE TABLE `__new_transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`asset_id` integer NOT NULL,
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
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_transactions`("id", "asset_id", "type", "date", "quantity", "unit_price", "gross_amount", "tax_amount", "fee_amount", "contracted_rate", "split_ratio", "notes", "created_at") SELECT "id", "asset_id", "type", "date", "quantity", "unit_price", "gross_amount", "tax_amount", "fee_amount", "contracted_rate", "split_ratio", "notes", "created_at" FROM `transactions`;--> statement-breakpoint
DROP TABLE `transactions`;--> statement-breakpoint
ALTER TABLE `__new_transactions` RENAME TO `transactions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `transactions_asset_date_idx` ON `transactions` (`asset_id`,`date`);
