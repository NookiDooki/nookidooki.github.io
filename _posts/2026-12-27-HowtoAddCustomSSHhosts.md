---
layout: post
title: "How to add friendly hostnames on macos for SSH sessions"
date: 2026-12-27 00:00:00 +0100
categories: SSH MacOS
---

# SO
I was working with UTM vm's on my MacOS machine and realized that there must be a better way to connect to them using my terminal besides needing to memorize all the ip's or spam the up arrow to use the same command.

I found that you can configure the `~/.ssh/config` file so that you can use any hostname you want. Kind of like editing your local host file but specifically for SSH.

ANYWAY, here's the template you can use to do so yourself:

### SSH Config Tempalte for friendly hostnames

{% highlight yaml %}
Host [Enter the name you'd like}
    HostName [Ip address of the host]
    User [Username you'd like to connect with]

{% endhighlight %}


I accept bitcoin for information like this yk

![TETOPEAR](https://cdn3.emoji.gg/emojis/55938-tetopear.gif)

