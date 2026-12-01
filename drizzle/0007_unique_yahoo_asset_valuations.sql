DELETE FROM `market_valuations`
WHERE `source` = 'YAHOO'
	AND `id` NOT IN (
		SELECT MAX(`id`)
		FROM `market_valuations`
		WHERE `source` = 'YAHOO'
		GROUP BY `asset_id`, `date`
	);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_valuations_yahoo_asset_date_uidx`
	ON `market_valuations` (`asset_id`, `date`)
	WHERE `source` = 'YAHOO';
