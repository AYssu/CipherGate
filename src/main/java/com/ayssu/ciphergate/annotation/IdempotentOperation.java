package com.ayssu.ciphergate.annotation;

import java.lang.annotation.*;

/** An optional Idempotency-Key makes retries of a management mutation replay its committed result. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface IdempotentOperation { }
