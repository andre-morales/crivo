DELETE FROM `bill_entry_participants` WHERE `entry_id` IN (SELECT `id` FROM `bill_entries` WHERE `installment_plan_id` IS NOT NULL);
--> statement-breakpoint
DELETE FROM `bill_entries` WHERE `installment_plan_id` IS NOT NULL;
--> statement-breakpoint
DELETE FROM `bill_installment_plans`;
--> statement-breakpoint
ALTER TABLE `bill_installment_plans` ADD COLUMN `split_scope` text DEFAULT 'SHARED' NOT NULL;
--> statement-breakpoint
ALTER TABLE `bill_installment_plans` ADD COLUMN `active` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE TABLE `bill_installment_plan_participants` (
	`plan_id` integer NOT NULL,
	`member_id` integer NOT NULL,
	`weight` text DEFAULT '1' NOT NULL,
	PRIMARY KEY(`plan_id`, `member_id`),
	FOREIGN KEY (`plan_id`) REFERENCES `bill_installment_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `bill_members`(`id`) ON UPDATE no action ON DELETE cascade
);
