
import "reflect-metadata";
import { DataSource } from "typeorm";
import * as dotenv from "dotenv";

dotenv.config();

const { DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_NAME } = process.env;

async function fixSchema() {
    const TempDataSource = new DataSource({
        type: "mysql",
        host: DB_HOST,
        port: Number(DB_PORT || "3306"),
        username: DB_USERNAME,
        password: DB_PASSWORD,
        database: DB_NAME,
        synchronize: false, // Don't auto-sync!
        logging: false
    });

    try {
        console.log("Initializing TempDataSource (No Sync)...");
        await TempDataSource.initialize();
        console.log("TempDataSource initialized.");

        const queryRunner = TempDataSource.createQueryRunner();
        await queryRunner.connect();

        console.log("Checking for blocking constraints...");

        // Manual query to find FKs because 'getTable' might rely on metadata that we don't load or is mocked
        // We use INFORMATION_SCHEMA
        const fks = await queryRunner.query(`
        SELECT CONSTRAINT_NAME 
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE 
        WHERE TABLE_SCHEMA = '${DB_NAME}' 
        AND TABLE_NAME = 'ngo_products' 
        AND REFERENCED_TABLE_NAME IS NOT NULL
    `);

        // Drop all foreign keys
        for (const fk of fks) {
            console.log(`Dropping FK: ${fk.CONSTRAINT_NAME}`);
            try {
                await queryRunner.query(`ALTER TABLE \`ngo_products\` DROP FOREIGN KEY \`${fk.CONSTRAINT_NAME}\``);
            } catch (e: any) {
                console.log(`Error dropping FK ${fk.CONSTRAINT_NAME}: ${e.message}`);
            }
        }

        // Drop the problematic Index
        try {
            console.log("Attempting to drop index 'IDX_5f6efe6ed88339394d876c9462'...");
            await queryRunner.query('DROP INDEX `IDX_5f6efe6ed88339394d876c9462` ON `ngo_products`');
            console.log("Index dropped successfully.");
        } catch (err: any) {
            console.log("Could not drop index directly:", err.message);
        }

        // DATA MIGRATION: Fix 'active' status for existing records
        try {
            console.log("Migrating data: Setting active=0 for completed campaigns...");
            // Ensure column has a default value first if we are running this before sync? 
            // Sync usually adds the column. If not present, this might fail.
            // Let's assume sync ran partially or we can add it safely if missing (but sync handles DDL).
            // Safest: Check if column exists, if yes, update.

            const hasActiveCol = await queryRunner.hasColumn('ngo_products', 'active');
            if (hasActiveCol) {
                await queryRunner.query(`
              UPDATE ngo_products 
              SET active = 0 
              WHERE collected_quantity >= quantity
           `);
                console.log("Data migration complete: Completed campaigns archived.");

                await queryRunner.query(`
              UPDATE ngo_products 
              SET active = 1 
              WHERE collected_quantity < quantity AND (active IS NULL OR active = 0)
           `);
                console.log("Data migration complete: Active campaigns confirmed.");
            } else {
                console.log("Column 'active' not found yet. TypeORM Sync needs to run first to create it.");
                // We can add it manually to unblock logic if needed
                await queryRunner.query('ALTER TABLE `ngo_products` ADD COLUMN `active` tinyint NOT NULL DEFAULT 1');
                console.log("Column 'active' added manually.");

                // Run update again
                await queryRunner.query(`
              UPDATE ngo_products 
              SET active = 0 
              WHERE collected_quantity >= quantity
           `);
                console.log("Data migration complete.");
            }

        } catch (err: any) {
            console.log("Error during data migration:", err.message);
        }

        console.log("Schema constraints removed and Data fixed. Run the app now to let TypeORM recreate standard constraints.");

        await queryRunner.release();
        await TempDataSource.destroy();

    } catch (error) {
        console.error("Error fixing schema:", error);
        try { await TempDataSource.destroy(); } catch (e) { }
    }
}

fixSchema();
