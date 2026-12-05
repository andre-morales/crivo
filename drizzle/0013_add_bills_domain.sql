CREATE TABLE `bill_members` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`default_income` text,
	`income_cap_percent` text,
	`default_weight` text DEFAULT '1' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bill_members_user_name_uidx` ON `bill_members` (`user_id`,`name`);--> statement-breakpoint
CREATE TABLE `bill_payment_methods` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`owner_member_id` integer NOT NULL,
	`closing_day` integer,
	`due_day` integer,
	`active` integer DEFAULT 1 NOT NULL,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_member_id`) REFERENCES `bill_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bill_payment_methods_user_name_uidx` ON `bill_payment_methods` (`user_id`,`name`);--> statement-breakpoint
CREATE INDEX `bill_payment_methods_user_owner_idx` ON `bill_payment_methods` (`user_id`,`owner_member_id`);--> statement-breakpoint
CREATE TABLE `bill_recurring_templates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`due_day` integer NOT NULL,
	`amount_mode` text NOT NULL,
	`default_amount` text,
	`payment_method_id` integer,
	`paid_by_member_id` integer NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payment_method_id`) REFERENCES `bill_payment_methods`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`paid_by_member_id`) REFERENCES `bill_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bill_recurring_templates_user_name_uidx` ON `bill_recurring_templates` (`user_id`,`name`);--> statement-breakpoint
CREATE TABLE `bill_recurring_template_participants` (
	`template_id` integer NOT NULL,
	`member_id` integer NOT NULL,
	`weight` text DEFAULT '1' NOT NULL,
	PRIMARY KEY(`template_id`, `member_id`),
	FOREIGN KEY (`template_id`) REFERENCES `bill_recurring_templates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `bill_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `bill_cycles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`reference_month` text NOT NULL,
	`status` text DEFAULT 'OPEN' NOT NULL,
	`closed_date` text,
	`closed_at` text,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bill_cycles_user_month_uidx` ON `bill_cycles` (`user_id`,`reference_month`);--> statement-breakpoint
CREATE TABLE `bill_cycle_members` (
	`cycle_id` integer NOT NULL,
	`member_id` integer NOT NULL,
	`income` text,
	`income_cap_percent` text,
	`participates` integer DEFAULT 1 NOT NULL,
	PRIMARY KEY(`cycle_id`, `member_id`),
	FOREIGN KEY (`cycle_id`) REFERENCES `bill_cycles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `bill_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `bill_installment_plans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`description` text NOT NULL,
	`total_amount` text NOT NULL,
	`installment_count` integer NOT NULL,
	`purchase_date` text NOT NULL,
	`first_reference_month` text NOT NULL,
	`payment_method_id` integer,
	`paid_by_member_id` integer NOT NULL,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payment_method_id`) REFERENCES `bill_payment_methods`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`paid_by_member_id`) REFERENCES `bill_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bill_installment_plans_user_month_idx` ON `bill_installment_plans` (`user_id`,`first_reference_month`);--> statement-breakpoint
CREATE TABLE `bill_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`reference_month` text NOT NULL,
	`kind` text NOT NULL,
	`split_scope` text DEFAULT 'SHARED' NOT NULL,
	`status` text DEFAULT 'CONFIRMED' NOT NULL,
	`description` text NOT NULL,
	`date` text NOT NULL,
	`amount` text NOT NULL,
	`payment_method_id` integer,
	`paid_by_member_id` integer NOT NULL,
	`installment_plan_id` integer,
	`installment_number` integer,
	`installment_total` integer,
	`recurring_template_id` integer,
	`notes` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payment_method_id`) REFERENCES `bill_payment_methods`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`paid_by_member_id`) REFERENCES `bill_members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`installment_plan_id`) REFERENCES `bill_installment_plans`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`recurring_template_id`) REFERENCES `bill_recurring_templates`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `bill_entries_user_month_idx` ON `bill_entries` (`user_id`,`reference_month`);--> statement-breakpoint
CREATE TABLE `bill_entry_participants` (
	`entry_id` integer NOT NULL,
	`member_id` integer NOT NULL,
	`weight` text DEFAULT '1' NOT NULL,
	PRIMARY KEY(`entry_id`, `member_id`),
	FOREIGN KEY (`entry_id`) REFERENCES `bill_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `bill_members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `bill_cycle_snapshots` (
	`cycle_id` integer PRIMARY KEY NOT NULL,
	`snapshot_json` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`cycle_id`) REFERENCES `bill_cycles`(`id`) ON UPDATE no action ON DELETE cascade
);
