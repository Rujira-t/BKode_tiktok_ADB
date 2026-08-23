PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_generation_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`queue_item_id` text NOT NULL,
	`scene_id` text,
	`event_type` text NOT NULL,
	`level` text DEFAULT 'info' NOT NULL,
	`step` text,
	`message` text NOT NULL,
	`error_message` text,
	`detail_json` text DEFAULT '{}' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`queue_item_id`) REFERENCES `queue_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "generation_logs_event_type_check" CHECK("__new_generation_logs"."event_type" in (
        'character.started', 'character.accepted', 'character.completed',
        'character.reference.started', 'character.reference.completed',
        'flow.project.created',
        'scene.image.started', 'scene.image.accepted', 'scene.image.completed',
        'scene.video.started', 'scene.video.accepted', 'scene.video.completed', 'scene.video.skipped',
        'queue.finalizing', 'queue.merge.completed', 'queue.completed', 'queue.failed', 'queue.stopped'
      )),
	CONSTRAINT "generation_logs_level_check" CHECK("__new_generation_logs"."level" in ('info', 'error'))
);
--> statement-breakpoint
INSERT INTO `__new_generation_logs`("id", "project_id", "queue_item_id", "scene_id", "event_type", "level", "step", "message", "error_message", "detail_json", "created_at") SELECT "id", "project_id", "queue_item_id", "scene_id", "event_type", "level", "step", "message", "error_message", "detail_json", "created_at" FROM `generation_logs`;--> statement-breakpoint
DROP TABLE `generation_logs`;--> statement-breakpoint
ALTER TABLE `__new_generation_logs` RENAME TO `generation_logs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `generation_logs_project_created_idx` ON `generation_logs` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `generation_logs_queue_item_id_idx` ON `generation_logs` (`queue_item_id`);