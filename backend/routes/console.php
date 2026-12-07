<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('spine:inner-sleeve {username} {--remove}', function () {
    $id = \Illuminate\Support\Facades\DB::table('users')
        ->where('username', strtolower(ltrim($this->argument('username'), '@')))->value('id');
    if ($id === null) {
        $this->error('Unknown username.');
        return 1;
    }

    $badges = \Illuminate\Support\Facades\DB::table('profile_badges');
    $award = ['user_id' => $id, 'badge' => 'inner_sleeve'];
    if ($this->option('remove')) {
        $badges->where($award)->delete();
    } else {
        $badges->insertOrIgnore($award);
    }
    $this->info('Inner Sleeve updated.');
    return 0;
})->purpose('Grant or remove the Inner Sleeve profile badge');
