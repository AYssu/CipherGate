package com.ayssu.ciphergate.config;

import com.ayssu.ciphergate.service.DeveloperGithubBindingService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;

public final class DeveloperGithubAuthorizationResolver implements OAuth2AuthorizationRequestResolver {
    private final DefaultOAuth2AuthorizationRequestResolver delegate;
    private final DeveloperGithubBindingService bindings;
    public DeveloperGithubAuthorizationResolver(ClientRegistrationRepository clients, DeveloperGithubBindingService bindings) {
        delegate = new DefaultOAuth2AuthorizationRequestResolver(clients, "/api/oauth2/authorization");
        this.bindings = bindings;
    }
    @Override public OAuth2AuthorizationRequest resolve(HttpServletRequest request) {
        // The legacy entry remains supported by the same saved-request/state mechanism.
        OAuth2AuthorizationRequest authorization = request.getRequestURI().startsWith("/oauth2/authorization/")
                ? delegate.resolve(request, request.getRequestURI().substring("/oauth2/authorization/".length()))
                : delegate.resolve(request);
        return bind(request, authorization);
    }
    @Override public OAuth2AuthorizationRequest resolve(HttpServletRequest request, String registrationId) {
        return bind(request, delegate.resolve(request, registrationId));
    }
    private OAuth2AuthorizationRequest bind(HttpServletRequest request, OAuth2AuthorizationRequest authorization) {
        if (authorization == null || request.getParameter("binding") == null) return authorization;
        try { bindings.authorize(request, request.getParameter("binding"), authorization.getState()); }
        catch (IllegalArgumentException ex) { throw new OAuth2AuthenticationException(new OAuth2Error("invalid_binding"), "绑定请求已失效"); }
        return authorization;
    }
}
