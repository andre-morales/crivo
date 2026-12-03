CREATE TABLE `custom_benchmarks` (
	`user_id` integer NOT NULL,
	`symbol` text NOT NULL,
	`label` text NOT NULL,
	PRIMARY KEY(`user_id`, `symbol`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
