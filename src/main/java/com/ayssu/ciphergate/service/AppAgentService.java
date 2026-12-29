package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.dto.AgentCardActivity;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;

import com.ayssu.ciphergate.dto.AppAgentDTO;
import com.ayssu.ciphergate.dto.AgentBindUserDTO;

import java.util.List;
import java.util.Map;

public interface AppAgentService {
    Page<Map<String,Object>> ledger(Long appId, Long agentId, Long operatorId, int page, String action, String type);
    Page<AgentCardActivity> cardActivity(
            Long appId, Long agentId, int page, Long operatorId);

    Page<Map<String, Object>> myLedger(Long appId, Long userId, int page);

    List<com.ayssu.ciphergate.dto.MyAgentSummary> listMine(Long userId);

    List<AppAgentDTO> listByAppId(Long appId, Long operatorId);

    List<AppAgentDTO> history(Long appId, Long operatorId);

    void delete(Long appId, Long agentId, Long operatorId);

    AppAgentDTO create(Long appId, AppAgentDTO dto, Long operatorId);

    AppAgentDTO update(Long appId, Long agentId, AppAgentDTO dto, Long operatorId);

    void updatePermissions(Long appId, Long agentId, List<String> permissions, Long operatorId);

    void updateQuotas(Long appId, Long agentId, Map<String, Long> quotas, Long operatorId);

    AgentBindUserDTO findBindUserByGithubId(Long appId, String githubId, Long operatorId);

    AgentBindUserDTO findBindUser(Long appId, String identity, Long operatorId);
}

