package com.ayssu.ciphergate.mapper;

import com.ayssu.ciphergate.entity.AppAgent;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface AppAgentMapper extends BaseMapper<AppAgent> {
    @org.apache.ibatis.annotations.Select("SELECT * FROM app_agent WHERE app_id=#{appId} AND deleted=1 ORDER BY updated_at DESC")
    java.util.List<AppAgent> history(Long appId);

    @org.apache.ibatis.annotations.Insert("""
        INSERT INTO agent_card_ledger(agent_id,actor_id,action,key_type,quantity,unit_price,amount,balance)
        VALUES(#{agentId},#{actor},#{action},#{type},#{quantity},#{price},#{amount},#{balance})
        """)
    int recordCost(Long agentId, Long actor, String action, String type, Long quantity,
                   java.math.BigDecimal price, java.math.BigDecimal amount, java.math.BigDecimal balance);

    @org.apache.ibatis.annotations.Select("""
        <script>
        SELECT id,actor_id AS actorId,action,key_type AS keyType,quantity,unit_price AS unitPrice,
               amount,balance,created_at AS createdAt
        FROM agent_card_ledger WHERE agent_id=#{agentId} AND agent_id IN (SELECT id FROM app_agent WHERE app_id=#{appId})
        <if test="action != null"> AND action=#{action}</if>
        <if test="type != null"> AND key_type=#{type}</if>
        ORDER BY id DESC
        </script>
        """)
    com.baomidou.mybatisplus.extension.plugins.pagination.Page<java.util.Map<String,Object>> ledger(
        com.baomidou.mybatisplus.extension.plugins.pagination.Page<java.util.Map<String,Object>> page,
        Long appId, Long agentId, String action, String type);
}
