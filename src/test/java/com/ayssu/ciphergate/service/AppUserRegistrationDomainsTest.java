package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.mapper.*;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AppUserRegistrationDomainsTest {
    ApplicationMapper applications=mock(ApplicationMapper.class);
    AppUserMapper users=mock(AppUserMapper.class);
    AppUserRegisterOtpRedisService otp=mock(AppUserRegisterOtpRedisService.class);
    SystemSmtpMailService mail=mock(SystemSmtpMailService.class);
    UserMembershipService memberships=mock(UserMembershipService.class);
    AppUserRegisterVerificationService service=new AppUserRegisterVerificationService(applications,users,otp,mail,mock(PublicAbuseGuard.class),memberships);
    @Test void blockedDomainNeverSendsOtpOrConsumesQuotaEvenWithPreviouslyIssuedCode() {
        Application app=new Application();app.setId(1L);app.setOwnerId(7L);app.setStatus(1);app.setRegistrationEmailDomains("qq.com");
        when(applications.selectById(1L)).thenReturn(app);when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        assertThrows(IllegalArgumentException.class,()->service.sendRegisterEmailVerificationCode(1L,"a@other.test","ip"));
        assertThrows(IllegalArgumentException.class,()->service.completeSelfRegister(1L,"account","a@other.test","123456","secret123"));
        verifyNoInteractions(otp,users,memberships);
        verify(mail,never()).sendPlainText(anyString(),anyString(),anyString());
    }
    @Test void policiesBelongToEachApplicationInsteadOfOneSharedDefault() {
        Application qq=new Application();qq.setId(1L);qq.setOwnerId(7L);qq.setStatus(1);qq.setRegistrationEmailDomains("qq.com");
        Application any=new Application();any.setId(2L);any.setOwnerId(7L);any.setStatus(1);any.setRegistrationEmailDomains("");
        when(applications.selectById(1L)).thenReturn(qq);when(applications.selectById(2L)).thenReturn(any);
        when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        when(otp.reserveSend(2L,"a@other.test")).thenReturn(false);
        assertThrows(IllegalArgumentException.class,()->service.sendRegisterEmailVerificationCode(1L,"a@other.test","ip"));
        assertThrows(IllegalStateException.class,()->service.sendRegisterEmailVerificationCode(2L,"a@other.test","ip"));
        verify(otp).reserveSend(2L,"a@other.test"); verify(otp,never()).reserveSend(eq(1L),anyString());
    }
}
