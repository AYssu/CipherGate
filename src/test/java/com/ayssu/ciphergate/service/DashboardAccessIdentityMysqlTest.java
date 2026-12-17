package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.mapper.AccessEventMapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.mapping.Environment;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.mybatis.spring.transaction.SpringManagedTransactionFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.LocalDateTime;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

@Tag("integration")
@EnabledIfEnvironmentVariable(named = "CIPHERGATE_MIGRATION_JDBC_URL", matches = ".+")
class DashboardAccessIdentityMysqlTest {
    @Test void loginIdentityBelongsToTheSameApplicationAndDoesNotExposeDeletedOrUnrelatedAccounts() throws Exception {
        String url = System.getenv("CIPHERGATE_MIGRATION_JDBC_URL");
        if (!url.matches("jdbc:mysql://[^/]+/ciphergate_migration_test(?:\\?.*)?")) throw new IllegalArgumentException("Isolated database required");
        var ds = new DriverManagerDataSource(url, System.getenv().getOrDefault("CIPHERGATE_MIGRATION_JDBC_USER", "root"), System.getenv().getOrDefault("CIPHERGATE_MIGRATION_JDBC_PASSWORD", ""));
        var jdbc = new JdbcTemplate(ds);
        // Migration failure tests deliberately leave invalid history; each fixture owns a clean test database.
        try (var connection = ds.getConnection(); var statement = connection.createStatement()) {
            statement.execute("SET FOREIGN_KEY_CHECKS=0");
            for (String table : jdbc.queryForList("SHOW TABLES", String.class)) statement.execute("DROP TABLE `" + table.replace("`", "``") + "`");
            statement.execute("SET FOREIGN_KEY_CHECKS=1");
        }
        Flyway.configure().dataSource(ds).locations("classpath:db/migration").load().migrate();
        var config = new MybatisConfiguration(); config.setMapUnderscoreToCamelCase(true);
        config.setEnvironment(new Environment("dashboard-identity", new SpringManagedTransactionFactory(), ds));
        try (var stream = Resources.getResourceAsStream("mapper/AccessEventMapper.xml")) {
            new XMLMapperBuilder(stream, config, "mapper/AccessEventMapper.xml", config.getSqlFragments()).parse();
        }
        var mapper = new SqlSessionTemplate(new MybatisSqlSessionFactoryBuilder().build(config)).getMapper(AccessEventMapper.class);
        new TransactionTemplate(new DataSourceTransactionManager(ds)).execute(status -> {
            status.setRollbackOnly();
            jdbc.update("INSERT INTO users(id,github_id,login) VALUES (880001,'identity-test','identity-test')");
            for (long app : List.of(880002L, 880003L)) jdbc.update("INSERT INTO application(id,owner_id,app_name,app_key,app_secret) VALUES (?,880001,'test',?,'test-only')", app, "identity-" + app);
            jdbc.update("INSERT INTO app_user(id,app_id,username,email) VALUES (880010,880002,'小张','zhang@example.test'),(880011,880003,'其他应用账号','other@example.test')");
            jdbc.update("INSERT INTO app_user(id,app_id,username,email,deleted) VALUES (880012,880002,'已删除账号','deleted@example.test',1)");
            for (long ref : List.of(880010L, 880011L, 880012L)) jdbc.update("INSERT INTO access_event(event_type,app_id,ref_id,created_at) VALUES ('APP_USER_HTTP_LOGIN',880002,?,NOW())", ref);
            jdbc.update("INSERT INTO access_event(event_type,app_id,ref_id,created_at) VALUES ('CARD_LOGIN',880002,880010,NOW()),('APP_USER_HTTP_LOGIN',880003,880011,NOW())");
            var rows = mapper.selectRecentLogins(List.of(880002L), LocalDateTime.now().minusDays(1), LocalDateTime.now().plusDays(1), 100, 0);
            assertEquals(4, rows.size());
            var account = rows.stream().filter(row -> Long.valueOf(880010).equals(row.getUserId())).findFirst().orElseThrow();
            assertEquals("小张", account.getUsername()); assertEquals("zhang@example.test", account.getEmail());
            assertEquals("user_880010", account.getIdentityId());
            for (var row : rows) if (row != account) { assertNull(row.getUsername()); assertNull(row.getEmail()); }
            assertTrue(mapper.selectRecentLogins(List.of(), LocalDateTime.now().minusDays(1), LocalDateTime.now().plusDays(1), 10, 0).isEmpty());
            return null;
        });
    }
}
