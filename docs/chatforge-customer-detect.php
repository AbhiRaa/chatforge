<?php
/**
 * Plugin Name: ChatForge Customer Detection
 * Description: Passes logged-in customer data to ChatForge chatbot for personalized experience.
 * Version: 1.0.0
 * Author: ChatForge
 * License: GPL v2 or later
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('wp_footer', function () {
    if (!is_user_logged_in()) {
        return;
    }

    $user = wp_get_current_user();
    $customer_data = array(
        'id'        => $user->ID,
        'email'     => $user->user_email,
        'firstName' => get_user_meta($user->ID, 'billing_first_name', true) ?: $user->first_name,
        'lastName'  => get_user_meta($user->ID, 'billing_last_name', true) ?: $user->last_name,
        'phone'     => get_user_meta($user->ID, 'billing_phone', true),
    );

    // Remove empty values
    $customer_data = array_filter($customer_data, function ($value) {
        return $value !== '' && $value !== null;
    });

    // Emit under both the new (__cf_customer) and legacy (__chatforge_customer)
    // window keys so sites mid-migration keep working. The widget reads the new
    // key first and falls back to the legacy one.
    printf(
        '<script>window.__cf_customer = %s; window.__chatforge_customer = window.__cf_customer;</script>',
        wp_json_encode($customer_data)
    );
});
