package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.dto.AppUserDTO;
import com.ayssu.ciphergate.dto.ApplicationDTO;
import com.ayssu.ciphergate.entity.AppUser;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.mapper.AppUserMapper;
import com.ayssu.ciphergate.mapper.ApplicationLogMapper;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.service.impl.AppUserServiceImpl;
import com.ayssu.ciphergate.service.impl.ApplicationServiceImpl;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import org.apache.ibatis.mapping.Environment;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.mybatis.spring.transaction.SpringManagedTransactionFactory;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.AdditionalAnswers.delegatesTo;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Actual SQL NULL/unique-index/JSON/transaction checks, restricted to the isolated boot-test database. */
@Tag("integration")
@EnabledIfEnvironmentVariable(named = "CIPHERGATE_BOOT_JDBC_URL", matches = ".+")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ManagementProfileUpdateMysqlTest {
    JdbcTemplate jdbc;
    SqlSessionTemplate sessions;
    DataSourceTransactionManager transactions;
    long ownerId, appId, firstId, secondId;
    AppUserMapper realUsers;
    ApplicationMapper realApps;
    SecurityUtils security;

    @BeforeAll void database() {
        String url = System.getenv("CIPHERGATE_BOOT_JDBC_URL");
        if (!url.matches("jdbc:mysql://[^/]+/ciphergate_boot_test(?:\\?.*)?"))
            throw new IllegalArgumentException("Isolated ciphergate_boot_test database required");
        var source = new DriverManagerDataSource(url,
                System.getenv().getOrDefault("CIPHERGATE_BOOT_JDBC_USER", "root"),
                System.getenv().getOrDefault("CIPHERGATE_BOOT_JDBC_PASSWORD", ""));
        jdbc = new JdbcTemplate(source);
        Flyway.configure().dataSource(source).locations("classpath:db/migration").load().migrate();
        var config = new MybatisConfiguration(); config.setMapUnderscoreToCamelCase(true);
        config.setEnvironment(new Environment("management-profile", new SpringManagedTransactionFactory(), source));
        config.addMapper(AppUserMapper.class); config.addMapper(ApplicationMapper.class);
        sessions = new SqlSessionTemplate(new MybatisSqlSessionFactoryBuilder().build(config));
        transactions = new DataSourceTransactionManager(source);
        realUsers = sessions.getMapper(AppUserMapper.class); realApps = sessions.getMapper(ApplicationMapper.class);
    }

    @BeforeEach void fixture() {
        String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        ownerId = 4_000_000_000_000L + Math.floorMod(UUID.randomUUID().getMostSignificantBits(), 1_000_000_000_000L);
        appId = ownerId + 1; firstId = ownerId + 2; secondId = ownerId + 3;
        jdbc.update("INSERT INTO users(id,github_id,login) VALUES (?,?,?)", ownerId, "profile_" + suffix, "profile_" + suffix);
        jdbc.update("INSERT INTO application(id,owner_id,app_name,app_key,app_secret,unbind_time_deduct_mode,unbind_time_deduct_value,encryption_plugin,encryption_config) VALUES (?,?,?,?,'test-only','HOURS',2,'old-plugin',?)",
                appId, ownerId, "Original application", "profile_" + suffix, "{\"algorithm\":\"old\"}");
        for (long id : List.of(firstId, secondId))
            jdbc.update("INSERT INTO app_user(id,app_id,username,email,phone,nickname,avatar_url,signature,password) VALUES (?,?,?,?,?,?,?,?,?)",
                    id, appId, "user_" + id, id + "@example.test", "12345", "Original name", "https://example.test/avatar.png", "Original signature", "unchanged-hash");
        security = mock(SecurityUtils.class); when(security.isAdmin(ownerId)).thenReturn(true);
    }

    @AfterEach void cleanup() {
        if (appId == 0) return;
        jdbc.update("DELETE FROM application_log WHERE app_id=?", appId);
        jdbc.update("DELETE FROM app_user WHERE app_id=?", appId);
        jdbc.update("DELETE FROM application WHERE id=?", appId);
        jdbc.update("DELETE FROM users WHERE id=?", ownerId);
    }

    @Test void twoUsersCanClearAllOptionalFieldsWithoutEmptyEmailUniqueCollision() {
        var dto = new AppUserDTO(); dto.setEmail("  "); dto.setPhone(""); dto.setNickname(" ");
        dto.setAvatarUrl(""); dto.setSignature(" ");
        var service = accounts(realUsers);
        service.updateAppUser(firstId, dto, ownerId); service.updateAppUser(secondId, dto, ownerId);
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM app_user WHERE app_id=? AND email IS NULL AND phone IS NULL AND nickname IS NULL AND avatar_url IS NULL AND signature IS NULL", Integer.class, appId));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM app_user WHERE app_id=? AND email=''", Integer.class, appId));
        assertEquals("unchanged-hash", realUsers.selectById(firstId).getPassword());
    }

    @Test void omittedFieldsPersistAcrossRealMapperUpdate() {
        var dto = new AppUserDTO(); dto.setNickname("  Changed name  ");
        accounts(realUsers).updateAppUser(firstId, dto, ownerId);
        AppUser saved = realUsers.selectById(firstId);
        assertEquals("Changed name", saved.getNickname()); assertEquals(firstId + "@example.test", saved.getEmail());
        assertEquals("12345", saved.getPhone()); assertEquals("Original signature", saved.getSignature());
        assertEquals("https://example.test/avatar.png", saved.getAvatarUrl()); assertEquals("unchanged-hash", saved.getPassword());
    }

    @Test void failedNullClearRollsBackTheAlreadyWrittenUserFields() {
        var mapper = mock(AppUserMapper.class, delegatesTo(realUsers));
        doReturn(0).when(mapper).update(isNull(), any());
        var dto = new AppUserDTO(); dto.setEmail(""); dto.setNickname("Must roll back");
        assertThrows(IllegalStateException.class, () -> accounts(mapper).updateAppUser(firstId, dto, ownerId));
        AppUser saved = realUsers.selectById(firstId);
        assertEquals("Original name", saved.getNickname()); assertEquals(firstId + "@example.test", saved.getEmail());
    }

    @Test void pluginAndConfigurationCommitTogetherThroughTheirRealJsonMapping() {
        var logs = mock(ApplicationLogMapper.class);
        var dto = settings();
        applications(realApps, logs).updateApplication(appId, dto, ownerId);
        Application saved = realApps.selectById(appId);
        assertEquals("new-plugin", saved.getEncryptionPlugin()); assertEquals(dto.getEncryptionConfig(), saved.getEncryptionConfig());
        assertEquals(dto.getFeatures(), saved.getFeatures()); assertEquals("New notice", saved.getNotice());
        assertEquals("test-only", saved.getAppSecret());
        verify(logs).insert(any(com.ayssu.ciphergate.entity.ApplicationLog.class));
    }

    @Test void aZeroCountAfterTheApplicationWriteRollsBackPluginConfigAndDoesNotAudit() {
        var mapper = mock(ApplicationMapper.class, delegatesTo(realApps));
        doAnswer(call -> { realApps.updateById(call.getArgument(0, Application.class)); return 0; })
                .when(mapper).updateById(any(Application.class));
        var logs = mock(ApplicationLogMapper.class);
        assertThrows(IllegalStateException.class, () -> applications(mapper, logs).updateApplication(appId, settings(), ownerId));
        assertOriginalApplication(); verifyNoInteractions(logs);
    }

    @Test void deductionNullClearCommitsOrRollsBackWithAllOtherApplicationSettings() {
        var mapper = mock(ApplicationMapper.class, delegatesTo(realApps));
        doReturn(0).when(mapper).update(isNull(), any());
        var logs = mock(ApplicationLogMapper.class);
        var dto = settings(); dto.setUnbindTimeDeductMode("NONE");
        assertThrows(IllegalStateException.class, () -> applications(mapper, logs).updateApplication(appId, dto, ownerId));
        assertOriginalApplication(); verifyNoInteractions(logs);
        applications(realApps, logs).updateApplication(appId, dto, ownerId);
        assertEquals("NONE", realApps.selectById(appId).getUnbindTimeDeductMode());
        assertNull(jdbc.queryForObject("SELECT unbind_time_deduct_value FROM application WHERE id=?", BigDecimal.class, appId));
        assertEquals("new-plugin", realApps.selectById(appId).getEncryptionPlugin());
    }

    private ApplicationDTO settings() {
        var dto = new ApplicationDTO(); dto.setEncryptionPlugin("new-plugin");
        dto.setEncryptionConfig(Map.of("algorithm", "new")); dto.setFeatures(Map.of("trial", true)); dto.setNotice("New notice");
        return dto;
    }

    private void assertOriginalApplication() {
        Application saved = realApps.selectById(appId);
        assertEquals("old-plugin", saved.getEncryptionPlugin()); assertEquals(Map.of("algorithm", "old"), saved.getEncryptionConfig());
        assertEquals("HOURS", saved.getUnbindTimeDeductMode()); assertEquals(0, BigDecimal.valueOf(2).compareTo(saved.getUnbindTimeDeductValue()));
        assertNull(saved.getNotice());
    }

    private AppUserServiceImpl accounts(AppUserMapper mapper) {
        return transactional(ManagementProfileUpdateTest.accountService(mapper, realApps, security), AppUserServiceImpl.class);
    }

    private ApplicationServiceImpl applications(ApplicationMapper mapper, ApplicationLogMapper logs) {
        return transactional(ManagementProfileUpdateTest.applicationService(mapper, logs, mock(UserMapper.class), security), ApplicationServiceImpl.class);
    }

    private <T> T transactional(T target, Class<T> type) {
        var factory = new ProxyFactory(target); factory.setProxyTargetClass(true);
        factory.addAdvice(new TransactionInterceptor(transactions, new AnnotationTransactionAttributeSource()));
        return type.cast(factory.getProxy());
    }
}
