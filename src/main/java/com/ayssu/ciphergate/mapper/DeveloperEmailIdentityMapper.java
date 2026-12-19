package com.ayssu.ciphergate.mapper;

import org.apache.ibatis.annotations.*;

@Mapper
public interface DeveloperEmailIdentityMapper {
    @Select("SELECT user_id FROM developer_email_identity WHERE email=#{email}")
    Long findUserId(String email);

    @Select("SELECT email FROM developer_email_identity WHERE user_id=#{id}")
    String findEmail(Long id);

    @Insert("INSERT INTO developer_email_identity(user_id,email) VALUES(#{id},#{email})")
    int insert(@Param("id") Long id, @Param("email") String email);

    @Update("UPDATE developer_email_identity SET email=#{email} WHERE user_id=#{id}")
    int update(@Param("id") Long id, @Param("email") String email);
}
