package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.portal.service.PortalOtpService;
import org.junit.jupiter.api.Test;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DeveloperEmailDispatcherTest {
    DeveloperEmailIdentityService identities=mock(DeveloperEmailIdentityService.class);
    PortalOtpService otp=mock(PortalOtpService.class);
    ExecutorService executor=mock(ExecutorService.class);
    DeveloperEmailDispatcher dispatcher=new DeveloperEmailDispatcher(identities,otp,executor);
    @Test void lookupAndDeliveryRunInWorkerForBothExistingAndMissingAccounts() {
        dispatcher.dispatch("u@example.test","DEV_PASSWORD_RECOVER",false);
        verifyNoInteractions(identities,otp);
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);verify(executor).execute(task.capture());
        task.getValue().run();verify(otp,never()).send(anyString(),anyString());
        when(identities.find("u@example.test")).thenReturn(new User());task.getValue().run();
        verify(otp).send("u@example.test","DEV_PASSWORD_RECOVER");
    }
    @Test void occupiedRegistrationDoesNotSendAndQueueRejectionIsObservable() {
        doAnswer(invocation -> { ((Runnable)invocation.getArgument(0)).run();return null; }).when(executor).execute(any());
        dispatcher.dispatch("u@example.test","DEV_REGISTER",true);
        verify(otp,never()).send(anyString(),anyString());
        doThrow(new RejectedExecutionException()).when(executor).execute(any());
        assertThrows(org.springframework.web.server.ResponseStatusException.class,()->dispatcher.dispatch("u@example.test","DEV_REGISTER",true));
    }
}
