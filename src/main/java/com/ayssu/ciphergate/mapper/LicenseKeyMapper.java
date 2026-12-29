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
