package com.ayssu.ciphergate.mapper;

import com.ayssu.ciphergate.dto.AgentCardActivity;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;

import com.ayssu.ciphergate.entity.LicenseKey;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * 卡密Mapper
 */
@Mapper
public interface LicenseKeyMapper extends BaseMapper<LicenseKey> {
    @Select("""
            <script>
            SELECT COUNT(*) AS licenseTotal,
              COALESCE(SUM(state = 1), 0) AS licenseUnused,
              COALESCE(SUM(state = 2), 0) AS licenseActive,
              COALESCE(SUM(state = 3), 0) AS licenseExpired,
              COALESCE(SUM(state = 4), 0) AS licenseDisabled,
              COALESCE(SUM(state = 5), 0) AS licenseRedeemed
            FROM (
              SELECT CASE WHEN redeemed_at IS NOT NULL THEN 5
                          WHEN status = 4 THEN 4
                          WHEN status = 3 OR expires_at &lt;= #{now} THEN 3
                          WHEN first_used_at IS NOT NULL OR status = 2 THEN 2 ELSE 1 END AS state
              FROM license_key WHERE deleted = 0 AND app_id IN
              <foreach collection="appIds" item="id" open="(" separator="," close=")">#{id}</foreach>
            ) cards
            </script>
            """)
    com.ayssu.ciphergate.dto.DashboardOverviewDTO summarizeInventory(
            @Param("appIds") java.util.List<Long> appIds, @Param("now") java.time.LocalDateTime now);


    @Select("SELECT COUNT(*) FROM license_key WHERE key_code = #{keyCode}")
    int countByKeyCodeGlobal(@Param("keyCode") String keyCode);

    @Select("SELECT COUNT(*) FROM license_key WHERE key_code = #{keyCode} AND deleted = 1")
    int countByKeyCodeDeleted(@Param("keyCode") String keyCode);

    @Select("""
            SELECT id, key_type AS keyType, source, created_at AS createdAt, deleted
            FROM license_key WHERE app_id = #{appId} AND agent_id = #{agentId}
            ORDER BY id DESC
            """)
    Page<AgentCardActivity> listAgentCardActivity(
            Page<AgentCardActivity> page,
            @Param("appId") Long appId, @Param("agentId") Long agentId);

    String MEMBERSHIP_LICENSE_COUNT = """
            SELECT COUNT(*) FROM license_key card
            LEFT JOIN application app ON app.id = card.app_id AND card.agent_id IS NOT NULL
            WHERE (card.agent_id IS NULL AND card.owner_id = #{userId})
               OR (card.agent_id IS NOT NULL AND COALESCE(app.owner_id, card.owner_id) = #{userId})
            """;

    @Select(MEMBERSHIP_LICENSE_COUNT)
    long countAllByKeyOwner(@Param("userId") Long userId);

    @Select(MEMBERSHIP_LICENSE_COUNT + " FOR UPDATE")
    long countAllByKeyOwnerForUpdate(@Param("userId") Long userId);
}
