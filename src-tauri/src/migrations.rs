use tauri_plugin_sql::{Migration, MigrationKind};

pub fn all() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "initialize_app_metadata",
            sql: include_str!("../migrations/0001_app_metadata.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_matches_and_lookups",
            sql: include_str!("../migrations/0002_matches_and_lookups.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "seed_workbook",
            sql: include_str!("../migrations/0003_workbook_seed.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "add_deathwatch_team",
            sql: include_str!("../migrations/0004_add_deathwatch_team.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "create_calculator_storage",
            sql: include_str!("../migrations/0005_calculator.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "create_calculator_targets",
            sql: include_str!("../migrations/0006_calculator_targets.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "add_calculator_operative_health",
            sql: include_str!("../migrations/0007_calculator_operative_health.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "archive_calculator_workspace_before_reset",
            sql: include_str!("../migrations/0008_calculator_workspace_recovery.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "add_battleclade_team",
            sql: include_str!("../migrations/0009_add_battleclade_team.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::{migrate::Migrator, sqlite::SqlitePoolOptions};
    use std::borrow::Cow;

    fn migrator(through: i64) -> Migrator {
        Migrator {
            migrations: Cow::Owned(
                all()
                    .into_iter()
                    .filter(|m| m.version <= through)
                    .map(|m| {
                        sqlx::migrate::Migration::new(
                            m.version,
                            m.description.into(),
                            m.kind.into(),
                            m.sql.into(),
                            false,
                        )
                    })
                    .collect(),
            ),
            ..Migrator::DEFAULT
        }
    }

    #[tokio::test]
    async fn upgrades_and_reapplies_without_losing_data() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(1).run(&pool).await.unwrap();
        sqlx::query("INSERT INTO app_metadata VALUES ('preserve', 'existing data')")
            .execute(&pool)
            .await
            .unwrap();
        migrator(2).run(&pool).await.unwrap();
        sqlx::raw_sql(include_str!("../../tests/fixtures/lookups.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO matches(id,your_team_id,opponent_team_id,map_id,crit_op_id,tac_op_id,primary_category,crit_op_score,tac_op_score,kill_op_score,opponent_score,notes) VALUES ('existing','team-sanctifiers','team-pathfinders','map-volkus','crit-loot','tac-retrieval','tacOp',2,6,5,15,'keep notes')")
            .execute(&pool).await.unwrap();
        migrator(2).run(&pool).await.unwrap();
        let value: String =
            sqlx::query_scalar("SELECT value FROM app_metadata WHERE key='preserve'")
                .fetch_one(&pool)
                .await
                .unwrap();
        let notes: String = sqlx::query_scalar("SELECT notes FROM matches WHERE id='existing'")
            .fetch_one(&pool)
            .await
            .unwrap();
        let versions: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations WHERE success=1")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(value, "existing data");
        assert_eq!(notes, "keep notes");
        assert_eq!(versions, 2);
        pool.close().await;
    }

    #[tokio::test]
    async fn workbook_seed_upgrades_once() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(2).run(&pool).await.unwrap();
        migrator(3).run(&pool).await.unwrap();
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM matches")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count, 11);
        sqlx::query("DELETE FROM matches WHERE id='workbook-v1-row-2'")
            .execute(&pool)
            .await
            .unwrap();
        migrator(3).run(&pool).await.unwrap();
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM matches")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count, 10);
        pool.close().await;
    }

    #[tokio::test]
    async fn deathwatch_is_available_after_upgrade() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(3).run(&pool).await.unwrap();
        migrator(4).run(&pool).await.unwrap();
        let team: (String, i64, i64) = sqlx::query_as(
            "SELECT name, active, is_official FROM lookup_values WHERE kind='team' AND name_key='deathwatch'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(team, ("Deathwatch".into(), 1, 1));
        pool.close().await;
    }

    #[tokio::test]
    async fn battleclade_is_available_after_upgrade() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(8).run(&pool).await.unwrap();
        migrator(9).run(&pool).await.unwrap();
        let team: (String, i64, i64) = sqlx::query_as(
            "SELECT name, active, is_official FROM lookup_values WHERE id='team-battleclade'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(team, ("Battleclade".into(), 1, 1));
        pool.close().await;
    }

    #[tokio::test]
    async fn calculator_storage_upgrades_without_changing_match_history() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(4).run(&pool).await.unwrap();
        sqlx::query("INSERT INTO matches(id,your_team_id,opponent_team_id,map_id,crit_op_id,tac_op_id,primary_category,crit_op_score,tac_op_score,kill_op_score,opponent_score,notes) VALUES ('before-calculator','team-sanctifiers','team-pathfinders','map-tomb-world','critOp-download','tacOp-plant-banner','tacOp',2,6,5,15,'preserve')")
            .execute(&pool)
            .await
            .unwrap();
        migrator(5).run(&pool).await.unwrap();
        let notes: String =
            sqlx::query_scalar("SELECT notes FROM matches WHERE id='before-calculator'")
                .fetch_one(&pool)
                .await
                .unwrap();
        let calculator_tables: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name LIKE 'calculator_%'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(notes, "preserve");
        assert_eq!(calculator_tables, 4);
        for index in 0..11 {
            sqlx::query("INSERT INTO calculator_recent(id, fingerprint, input_json, created_at) VALUES (?, ?, ?, ?)")
                .bind(format!("recent-{index}"))
                .bind(format!("fingerprint-{index}"))
                .bind("{}")
                .bind(format!("2026-01-01T00:00:{index:02}Z"))
                .execute(&pool)
                .await
                .unwrap();
        }
        let recent_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM calculator_recent")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(recent_count, 10);
        pool.close().await;
    }

    #[tokio::test]
    async fn target_library_is_added_without_rebuilding_calculator_storage() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(5).run(&pool).await.unwrap();
        sqlx::query("INSERT INTO calculator_weapons(id, mode, name, name_key, profile_json, created_at, updated_at) VALUES ('weapon','shoot','Rifle','rifle','{}','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')")
            .execute(&pool)
            .await
            .unwrap();
        migrator(6).run(&pool).await.unwrap();
        let weapon_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM calculator_weapons")
            .fetch_one(&pool)
            .await
            .unwrap();
        let target_table_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='calculator_targets'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(weapon_count, 1);
        assert_eq!(target_table_count, 1);
        pool.close().await;
    }

    #[tokio::test]
    async fn operative_health_migration_preserves_existing_melee_presets() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(6).run(&pool).await.unwrap();
        sqlx::query("INSERT INTO calculator_weapons(id, mode, name, name_key, profile_json, created_at, updated_at) VALUES ('melee-1','fight','Power Fist','power fist','{\"weaponName\":\"Power Fist\"}','2026-01-01T00:00:00Z','2026-01-02T00:00:00Z')")
            .execute(&pool)
            .await
            .unwrap();
        migrator(7).run(&pool).await.unwrap();
        let row: (String, String, String, i64) = sqlx::query_as(
            "SELECT id, name, profile_json, operative_health FROM calculator_weapons WHERE id='melee-1'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(row.0, "melee-1");
        assert_eq!(row.1, "Power Fist");
        assert_eq!(row.2, "{\"weaponName\":\"Power Fist\"}");
        assert_eq!(row.3, 8);
        pool.close().await;
    }

    #[tokio::test]
    async fn workspace_recovery_upgrade_preserves_bytes_and_reset_is_atomic() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(7).run(&pool).await.unwrap();
        let original = " { unsupported or corrupt JSON\n π ";
        sqlx::query("INSERT INTO calculator_workspace VALUES (1, 99, ?, 1, 248, 'broken window JSON', 'original timestamp')")
            .bind(original).execute(&pool).await.unwrap();
        migrator(8).run(&pool).await.unwrap();
        migrator(8).run(&pool).await.unwrap();
        let stored: String = sqlx::query_scalar("SELECT workspace_json FROM calculator_workspace")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(stored, original);
        // If archival fails, the original row must still exist unchanged.
        sqlx::raw_sql("CREATE TRIGGER reject_recovery BEFORE INSERT ON calculator_workspace_recovery BEGIN SELECT RAISE(ABORT, 'archive unavailable'); END;")
            .execute(&pool).await.unwrap();
        assert!(
            sqlx::query("DELETE FROM calculator_workspace WHERE singleton=1")
                .execute(&pool)
                .await
                .is_err()
        );
        let stored: String = sqlx::query_scalar("SELECT workspace_json FROM calculator_workspace")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(stored, original);
        sqlx::query("DROP TRIGGER reject_recovery")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM calculator_workspace WHERE singleton=1")
            .execute(&pool)
            .await
            .unwrap();
        let archived: (i64, String, i64, i64, String, String) = sqlx::query_as("SELECT schema_version, workspace_json, pinned_panel_open, pinned_panel_width, window_json, updated_at FROM calculator_workspace_recovery")
            .fetch_one(&pool).await.unwrap();
        assert_eq!(
            archived,
            (
                99,
                original.into(),
                1,
                248,
                "broken window JSON".into(),
                "original timestamp".into()
            )
        );
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM calculator_workspace")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count, 0);
        pool.close().await;
    }

    #[tokio::test]
    async fn sqlx_enforces_foreign_keys_on_each_pooled_connection() {
        let pool = SqlitePoolOptions::new()
            .max_connections(3)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        let mut connections = Vec::new();
        for _ in 0..3 {
            let mut connection = pool.acquire().await.unwrap();
            let enabled: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
                .fetch_one(&mut *connection)
                .await
                .unwrap();
            assert_eq!(enabled, 1);
            connections.push(connection);
        }
        drop(connections);
        pool.close().await;
    }

    #[tokio::test]
    async fn failed_migration_rolls_back_its_schema_changes() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator(1).run(&pool).await.unwrap();
        let mut broken = migrator(1);
        broken
            .migrations
            .to_mut()
            .push(sqlx::migrate::Migration::new(
                2,
                "deliberate_failure".into(),
                sqlx::migrate::MigrationType::ReversibleUp,
                "CREATE TABLE must_rollback(id INTEGER); INSERT INTO missing_table VALUES (1);"
                    .into(),
                false,
            ));
        assert!(broken.run(&pool).await.is_err());
        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE name='must_rollback'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(count, 0);
        migrator(2).run(&pool).await.unwrap();
        pool.close().await;
    }
}
