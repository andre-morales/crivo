DROP TABLE IF EXISTS `bill_cycle_snapshots`;
--> statement-breakpoint
UPDATE `bill_cycles` SET `status` = 'OPEN', `closed_date` = NULL, `closed_at` = NULL WHERE `status` = 'CLOSED';
--> statement-breakpoint
CREATE TABLE `bill_cycle_reports` (
	`cycle_id` integer PRIMARY KEY NOT NULL,
	`report_version` integer NOT NULL,
	`report_html` blob NOT NULL,
	`entry_count` integer NOT NULL,
	`total_shared_gross` text NOT NULL,
	`total_personal` text NOT NULL,
	`capped_member_names_json` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`cycle_id`) REFERENCES `bill_cycles`(`id`) ON UPDATE no action ON DELETE cascade
);
