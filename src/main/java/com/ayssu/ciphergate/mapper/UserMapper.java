package com.ayssu.ciphergate.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.ayssu.ciphergate.entity.User;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface UserMapper extends BaseMapper<User> {

    @org.apache.ibatis.annotations.Insert("INSERT INTO user_roles(user_id,role_id) SELECT #{userId},id FROM roles WHERE role_code='USER' AND status=1")
    int assignDeveloperRole(Long userId);

    @Select("SELECT COUNT(*) FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.status=1 AND r.status=1 AND r.role_code='SUPER_ADMIN'")
    long countActivePlatformAdministrators();

    @Select("SELECT u.* FROM users u " +
            "INNER JOIN user_roles ur ON u.id = ur.user_id " +
            "INNER JOIN roles r ON ur.role_id = r.id " +
            "WHERE r.role_code = #{roleCode} AND u.status = 1")
    List<User> selectUsersByRoleCode(@Param("roleCode") String roleCode);
}
