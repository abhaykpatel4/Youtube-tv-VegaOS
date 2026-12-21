module.exports = {
    dependency: {
        platforms: {
            kepler: {
                "autolink": {
                    "SockServer": {
                        "libraryName": "libSockServer.so",
                        "linkDynamic": true,
                        "provider": "application",
                        "components": [],
                        "turbomodules": [
                            "SockServer"
                        ]
                    }
                }
            },
        },
    },
};