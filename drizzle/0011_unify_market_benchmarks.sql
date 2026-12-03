ALTER TABLE `custom_benchmarks` RENAME TO `market_benchmarks`;
--> statement-breakpoint
INSERT OR IGNORE INTO `market_benchmarks` (`user_id`, `symbol`, `label`)
SELECT `id`, '^BVSP', 'IBOV' FROM `users`;
--> statement-breakpoint
INSERT OR IGNORE INTO `market_benchmarks` (`user_id`, `symbol`, `label`)
SELECT `id`, 'XFIX11.SA', 'IFIX' FROM `users`;
--> statement-breakpoint
INSERT OR IGNORE INTO `market_benchmarks` (`user_id`, `symbol`, `label`)
SELECT `id`, 'IVVB11.SA', 'IVVB11' FROM `users`;
--> statement-breakpoint
INSERT OR IGNORE INTO `ui_state` (`user_id`, `key`, `value`)
SELECT `id`, 'dashboard.marketBenchmarks', '["^BVSP","XFIX11.SA","IVVB11.SA"]' FROM `users`;
